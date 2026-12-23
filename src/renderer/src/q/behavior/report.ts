import { CT } from '@shared/bias/clock'
import { entryClock } from './time'
import { addDays, periodRange, tradingDayAt } from '@shared/trades/time'
import { isLive } from '@shared/trades/query'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import {
  evenWords,
  basisText,
  chooseBasis,
  ranges,
  totals,
  valueText,
  type Basis,
  type Journal,
  type Observation,
  type Range
} from '../insights/model'
import { dayFacts, dayRecordsOf, saysExitOnPlan, saysStopped } from './calendar'
import { dayKey, tradeKey, type Checkins, type DayNote, type Sight, type TradeNote, type TradeSeen } from './checkins'
import { pathThrough, type Bars, type Coverage, type Horizon, type PathRead, type Side } from './path'
import { MINUTE_MS, receiptOf, writtenBefore } from '../research/decisions'
import { enough, enoughGroup, notYet, rate } from '../sample'

export const periods = { ...ranges, d30: 'Last 30 days', d90: 'Last 90 days', year: 'This year' }
export type Span = Range | 'd30' | 'd90' | 'year'
export type MomentHint = {
  id: string
  kind: 'idea' | 'entry' | 'exit' | 'pass' | 'note'
  at: number
  /**
   * When he wrote it. A pass or idea counts as said at the time only when this shows it; one saved
   * before Q kept it (0.8.1) was saved as he said it (research/decisions.ts writtenTime).
   */
  writtenAt?: number
  text: string
  symbol?: string
  entryId?: string
  direction?: Side
}
export interface Scope {
  period?: Span
  symbol?: string
  horizon?: Horizon
  basis?: Basis
  setup?: string
}
/**
 * What Behavior reads. The calendar in Trades is the source: `entries` holds every trade with its
 * states, mistakes, rules and words, and `days` every day's page (the plan before the open, About
 * the day) in either calendar, as the journal store keeps them. `notes` are the check-ins he saved in Q
 * before Q stopped asking: read only, they fill in only what the calendar leaves unsaid for that
 * trade or day.
 */
export interface Inputs {
  journal: Journal
  entries: readonly Entry[]
  /** The day pages of both calendars, as the journal store keeps them (trades/store.ts `days`): by day, read as one page a day (calendar.ts `dayRecordsOf`). */
  days?: Readonly<Record<string, Entry>>
  config: JournalConfig
  notes: Checkins
  moments: readonly MomentHint[]
  /** The price set he chose, and the prices the app kept of his days (kept.ts), one set a market. */
  data?: Bars
  kept?: readonly Bars[]
  now: number
}
type Read = { source: 'Linked idea' | 'Journal bias' | 'Pass'; side: Side; anchor: number | null; path: PathRead | Coverage }
export type Decision = {
  id: string
  day: string
  title: string
  at: number | null
  symbol?: string
  direction?: Side
  text: string
  row?: Observation
  entry?: Entry
  read?: Read
  path?: PathRead | Coverage
  after?: PathRead
  mood: string[]
  following?: number
  nervous: boolean
  revenge: boolean
  earlyExit: boolean
  stopped: boolean
  exitAtStop: boolean
  timing?: 'early' | 'on plan' | 'late'
  /** How the exit went: from the trade's page (mistakes, words), else from an earlier check-in. */
  exit?: TradeNote['exit']
  confidence?: number
  confidenceFrom?: 'check-in' | 'words'
  sleep?: number
  flags: string[]
  size?: number
}
type PathDecision = Decision & { path: PathRead }
type ReadDecision = Decision & { read: Read & { path: PathRead } }
export const hasPath = (d: Decision): d is PathDecision => !!d.path && typeof d.path === 'object'
export const hasRead = (d: Decision): d is ReadDecision => !!d.read && typeof d.read.path === 'object'
/** "56%, range 39–72%" from 30 decided items, below that "not enough yet: 12 of 30" (q/sample.ts). */
export const rateText = (wins: number, total: number) => (total ? rate(wins, total) : '—')
export const pathTitle = (path: PathRead) => (path.aligned === true ? 'Aligned' : path.aligned === false ? 'Opposite' : 'Flat')
export const tradeCount = (n: number) => n + ' ' + (n === 1 ? 'trade' : 'trades')
const minute = 60_000
const byNewest = (a: Decision, b: Decision) => b.day.localeCompare(a.day) || (b.at ?? 0) - (a.at ?? 0) || a.id.localeCompare(b.id)
function sourceDays(today: string, period: Span) {
  if (period === 'd30' || period === 'd90') return { from: addDays(today, period === 'd30' ? -29 : -89), to: today }
  return period === 'last-week' ? periodRange({ type: 'week' }, addDays(today, -7)) : periodRange({ type: period }, today)
}

/** Said of a number that was not so: "could have been 5/5", "wish it was 4/5". */
const NOT_THE_RATING = /\b(?:should(?:'?ve|a)?|would(?:'?ve|a)?|could(?:'?ve|a)?|wish(?:ed)?|supposed to|aim(?:ing)? for|target(?:ing)?)\b[^.!?\n]{0,30}?\d{1,2}\s*(?:\/|out of)\s*(?:5|10)\b(?:\s+conf(?:idence)?\b)?/g
const OF = String.raw`(\d{1,2})\s*(?:\/|out of)\s*(5|10)\b(?!\s*(?:days|trades|times|wins|weeks|setups|\/))`
/** "confidence 4/5", "conf was like a 6 out of 10", "no confidence at all. 1/5." */
const CONFIDENCE_FIRST = new RegExp(
  String.raw`\bconf(?:idence)?(?: level)?(?: (?:is|was) (?:shot|low|high|gone|good|bad|down|up)[.,])?[\s:=-]*(?:(?:was|is|of|like|a|an|at|about|around|maybe|prob|probably|only|just|today|honestly|on (?:it|that|this)(?: one)?)\s+)*` + OF, 'g')
/** "4/5 confidence", "had 2/5 confidence in it"; not "execution 2/5 confidence 4/5", where the word belongs to the number after it. */
const CONFIDENCE_LAST = new RegExp(OF + String.raw`\s+(?:in |on )?(?:my )?conf(?:idence)?\b(?!(?: level)?[\s:=-]*(?:(?:was|is)\s+)?\d)`, 'g')

// Only explicit, unambiguous confidence ratings. An adjective or an unqualified digit is not a score.
export function ratingOf(words: string): number | undefined {
  if (!/conf/i.test(words)) return
  const clean = words
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (s) =>
      String(['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(s))
    )
    .replace(/’/g, "'")
    .replace(/\boutta\b/g, 'out of')
    .replace(NOT_THE_RATING, ' ')
  // By where its number stands, so one said both ways ("confidence 4/5 confidence") is one.
  const ratings = new Map<number, RegExpMatchArray>()
  for (const match of clean.matchAll(CONFIDENCE_FIRST)) ratings.set(match.index + match[0].search(/\d{1,2}\s*(?:\/|out of)/), match)
  for (const match of clean.matchAll(CONFIDENCE_LAST)) ratings.set(match.index, match)
  if (ratings.size !== 1 || /\b(?:not|never|no|target|aim for|actually|hypothetical|would)\b.{0,18}\bconf(?:idence)?\b/.test(clean))
    return
  const [rating] = ratings.values()
  const numerator = Number(rating![1]),
    denominator = Number(rating![2])
  if (numerator < 1 || numerator > denominator) return
  return (5 * numerator) / denominator
}
/** What a trade's page says of its exit, its entry, revenge and confidence; a field it says nothing of is left out. */
export interface PageSays {
  /** His Revenge trade tag. No tag says nothing (it is not "no revenge"). */
  revenge?: true
  exit?: 'cut early' | 'stopped' | 'on plan'
  /** His Entered early or Entered late tag (one of them). A rule followed says nothing of when he entered. */
  timing?: 'early' | 'late'
  confidence?: number
}

const CUT_EARLY = /\b(?:cut (?:it |my winner )?|closed |exited |took (?:profit|profits) )(?:too )?early\b/i
const STOPPED_AT_EXIT = /\b(?:i (?:got |was )?stopped out|my stop (?:got |was )?hit)\b/i

/**
 * What the trade's page in Trades says: his tags (a tag the app put in by default is not his) and
 * his words on it (his notes quoted in them are not: shared/trades/quotedNotes.ts). `said` adds
 * what he said to Q at the moment: the words of an exit bookmark, a rating at the entry.
 */
export function pageSays(d: EntryData, said: { exit?: string; confidence?: number } = {}): PageSays {
  const errors = new Set(d.mistakes.filter((m) => m.origin?.from !== 'default').map((m) => m.id))
  const words = withoutQuotedNotes(d.rawText)
  const cut = errors.has('cut-early') || CUT_EARLY.test(said.exit ?? '')
  const stopped = STOPPED_AT_EXIT.test(said.exit ?? '') || saysStopped(words)
  const exit = cut ? 'cut early' : stopped ? 'stopped' : saysExitOnPlan(words) ? 'on plan' : undefined
  const early = errors.has('early-entry'),
    late = errors.has('late-entry')
  const confidence = said.confidence ?? ratingOf(words)
  return {
    ...(errors.has('revenge') ? { revenge: true as const } : {}),
    ...(exit ? { exit } : {}),
    ...(early !== late ? { timing: early ? ('early' as const) : ('late' as const) } : {}),
    ...(confidence === undefined ? {} : { confidence })
  }
}

/** Where the trade's page and a check-in he saved before say different things, and which of the two counts. */
export interface Difference {
  field: 'revenge' | 'exit' | 'timing' | 'confidence'
  /** As his check-in has it: "No revenge", "Exit on plan", "Entry late", "Confidence 2/5". */
  checkin: string
  /** As the page has it. */
  page: string
  counts: 'check-in' | 'page'
  /** The page's answer is what he told Q at the moment (a bookmark linked to the trade), not its own tags or words. */
  told?: true
}

export interface Settled {
  revenge: boolean
  /** His check-in said no revenge, and it counts. */
  noRevenge: boolean
  exit?: TradeNote['exit']
  timing?: TradeNote['timing']
  confidence?: number
  confidenceFrom?: 'check-in' | 'words'
  differs: Difference[]
}

/** How each answer reads, as an earlier check-in shows it (checkins.ts `checkinText`). */
const labels = {
  revenge: (yes: boolean) => (yes ? 'Revenge' : 'No revenge'),
  exit: (exit: string) => 'Exit ' + exit,
  timing: (timing: string) => 'Entry ' + timing,
  confidence: (n: number) => 'Confidence ' + n + '/5'
}

/**
 * The trade's page and a check-in he saved in Q before it stopped asking, field by field. What
 * only one of them says counts. Where both say something and differ, his later word counts. Its
 * first sight (checkins.ts `seen`, kept by `firstSight`) decided which, and stands while the page
 * still gives the answer it gave then; once the page's answer changes, the page counts: he changed
 * it after the check-in. Never seen yet: the check-in when he saved it at or after the trade last
 * changed (`changedAt`, the entry's updatedAt), else the page. Each such field is a Difference,
 * shown on the trade's page beside the Earlier check-in so he can settle it there, and never
 * changed in silence. `told`: the fields whose answer on the page's side is what he told Q at the
 * moment (`tradeSide`).
 */
export function settle(page: PageSays, checkin: TradeNote | undefined, changedAt: number, told: readonly Difference['field'][] = []): Settled {
  const differs: Difference[] = []
  const later = !!checkin && checkin.at >= changedAt
  const seen = checkin?.seen
  /** Which of the two counts where they differ (see above). */
  const counts = (field: Difference['field'], own: unknown): Difference['counts'] =>
    seen && seen.page[field] !== own ? 'page' : (seen?.counts[field] ?? (later ? 'check-in' : 'page'))
  /** One field: the page's, the check-in's, or, when they differ, his later word. */
  function pick<T>(field: Difference['field'], own: T | undefined, saved: T | undefined, text: (value: T) => string): T | undefined {
    if (own === undefined) return saved
    if (saved === undefined || saved === own) return own
    const by = counts(field, own)
    differs.push({ field, checkin: text(saved), page: text(own), counts: by, ...(told.includes(field) ? { told: true as const } : {}) })
    return by === 'check-in' ? saved : own
  }
  const revenge = pick('revenge', page.revenge ? true : undefined, checkin?.revenge === undefined ? undefined : checkin.revenge === 'yes', labels.revenge) === true
  const exit = pick<NonNullable<TradeNote['exit']>>('exit', page.exit, checkin?.exit, labels.exit)
  const timing = pick<NonNullable<TradeNote['timing']>>('timing', page.timing, checkin?.timing, labels.timing)
  const confidence = pick('confidence', page.confidence, checkin?.confidence, labels.confidence)
  return {
    revenge,
    noRevenge: !revenge && checkin?.revenge === 'no',
    exit,
    timing,
    confidence,
    confidenceFrom: confidence === undefined ? undefined : confidence === page.confidence ? 'words' : 'check-in',
    differs
  }
}

/** Which counts where a day check-in's hours of sleep and the day's page differ: as `settle` decides for a trade. */
function sleepCounts(page: number, record: Entry | undefined, checkin: DayNote): 'check-in' | 'page' {
  const seen = checkin.seen
  if (seen && seen.sleep !== page) return 'page'
  return seen?.counts ?? (record && checkin.at >= record.updatedAt ? 'check-in' : 'page')
}

/** Hours slept: the day's page, a day check-in saved before, or, when they differ, his later word (`sleepCounts`). */
function laterSleep(page: number | undefined, record: Entry | undefined, checkin: DayNote | undefined): number | undefined {
  if (page === undefined) return checkin?.sleep
  if (checkin?.sleep === undefined || checkin.sleep === page) return page
  return sleepCounts(page, record, checkin) === 'check-in' ? checkin.sleep : page
}

/** What he told Q at the moment about a trade, from the bookmarks linked to it. */
export interface SaidToQ {
  /** The idea he said before the entry, about its market and side, written before it. */
  idea?: MomentHint
  /** The words of its one exit bookmark, at its exit. */
  exitText: string
  /** Those words, when they say outright how the exit went (no "not", "should", "if"…). */
  exit: string
  /** A rating he said at the entry, else in that idea. */
  confidence?: number
}

/** Whether a bookmark counts for its trade by `now`: said by then, and no pass written after its moment. */
const linkedBy = (m: MomentHint, now: number): boolean => Number.isFinite(m.at) && m.at <= now && !(m.kind === 'pass' && receiptOf(m) !== 'live')

/** The bookmarks linked to a trade that count for it by `now`. */
export const linkedTo = (entryId: string, moments: readonly MomentHint[], now: number): MomentHint[] => moments.filter((m) => m.entryId === entryId && linkedBy(m, now))

/** What he told Q at the moment, from a trade's linked bookmarks (`linked`): its idea, its exit, its entry. */
function saidToQ(row: Observation, direction: Side | undefined, linked: readonly MomentHint[]): SaidToQ {
  // Only a directly linked idea stated before the execution can evidence an ex-ante view.
  const idea = linked
    .filter(
      (m) =>
        m.kind === 'idea' &&
        m.direction &&
        row.start !== null &&
        m.at < row.start &&
        writtenBefore(m, row.start) &&
        m.symbol === row.symbol &&
        tradingDayAt(m.at, CT) === row.day
    )
    .sort((a, b) => b.at - a.at)[0]
  const closed = linked.filter(
    (m) =>
      m.kind === 'exit' &&
      row.start !== null &&
      m.at >= row.start &&
      row.end !== null &&
      Math.abs(m.at - row.end) <= 2 * minute &&
      (!m.symbol || m.symbol === row.symbol)
  )
  const exitText = closed.length === 1 ? closed[0]!.text : ''
  const exit = exitText && !/\b(?:not|never|no|didn['’]?t|could|perhaps|maybe|should|if|without|wasn['’]?t)\b/i.test(exitText) ? exitText : ''
  const opening = linked.filter(
    (m) =>
      m.kind === 'entry' &&
      row.start !== null &&
      Math.abs(m.at - row.start) <= 2 * minute &&
      (!m.symbol || m.symbol === row.symbol) &&
      (!m.direction || m.direction === direction) &&
      (row.end === null || m.at < row.end)
  )
  const openingScore = opening.length === 1 ? ratingOf(opening[0]!.text) : undefined
  return { idea, exitText, exit, confidence: openingScore ?? ratingOf(idea?.text ?? '') }
}

/**
 * The side of a trade an earlier check-in is compared with, built once for Behavior and for the
 * trade's page (TradeCheckin.tsx), so the differences he sees are the ones Behavior settles: what
 * its page says (`pageSays`), with what he told Q at the moment (`saidToQ`: an exit bookmark's
 * words, a rating at the entry or in the idea before it). `row`: the trade in the journal Behavior
 * reads (insights/model.ts `indexJournal`); without one, Behavior does not read the trade, and only
 * its page counts. `told`: the answers that are what he told Q, not the page's own.
 */
export function tradeSide(entry: Entry, row: Observation | undefined, linked: readonly MomentHint[]): { page: PageSays; told: Difference['field'][]; said: SaidToQ } {
  const d = entry.data
  if (!row) return { page: pageSays(d), told: [], said: { exitText: '', exit: '' } }
  const direction = d.origins.direction?.from === 'default' ? undefined : (d.direction ?? undefined)
  const said = saidToQ(row, direction, linked)
  const own = pageSays(d)
  const page = pageSays(d, { exit: said.exit, confidence: said.confidence })
  return { page, told: (['exit', 'confidence'] as const).filter((field) => page[field] !== own[field]), said }
}

/** A check-in's first sight of its trade's side: what it said, and which of the two counted where they differed. */
function tradeSeen(page: PageSays, checkin: TradeNote, changedAt: number, now: number): TradeSeen {
  const { differs } = settle(page, { ...checkin, seen: undefined }, changedAt)
  return { at: now, page: { ...page }, counts: Object.fromEntries(differs.map((d) => [d.field, d.counts])) }
}

const FIELDS = ['revenge', 'exit', 'timing', 'confidence'] as const

/**
 * A check-in's first sight after he changed the page: `was` and `own` are what the page itself said
 * before and after (`pageSays`), `side` what its side says now (`tradeSide`). An answer the page now
 * gives otherwise is his later word, and stays it: one he takes off and gives again counts over the
 * check-in it was first compared with. Null when the change gave no answer (a picture, a star).
 */
export function givenAgain(seen: TradeSeen, was: PageSays, own: PageSays, side: PageSays): TradeSeen | null {
  const given = FIELDS.filter((field) => was[field] !== own[field])
  if (!given.length) return null
  const page: PageSays = { ...seen.page }
  const counts = { ...seen.counts }
  for (const field of given) {
    delete page[field]
    delete counts[field]
    if (side[field] === undefined) continue
    Object.assign(page, { [field]: side[field] })
    counts[field] = 'page'
  }
  return { ...seen, page, counts }
}

/**
 * First sight of the check-ins he saved before (`settle`), for those not seen yet: for a trade,
 * what its side says now and which of the two counts where they differ (one Behavior does not read
 * yet, like a trade he only told Q, is seen by its page, so the import that confirms it moves none
 * of its answers); for a Chicago day with hours of sleep, the hours its page gives now and which counts where they
 * differ. Both decided as before, by when the page last changed. Kept with the check-ins
 * (checkins.ts `keepSight`), from then on a change to a page that has nothing to do with an answer
 * moves none of them.
 */
export function firstSight(input: Pick<Inputs, 'journal' | 'entries' | 'days' | 'config' | 'notes' | 'moments' | 'now'>): Sight {
  const { journal: j, entries, config, notes, moments, now } = input
  const sight: Sight = { trades: {}, days: {} }
  const unseen = new Set(Object.keys(notes.trades).filter((key) => !notes.trades[key]!.seen))
  if (unseen.size) {
    const index = new Map(entries.filter((e) => isLive(e) && e.data.kind === 'trade' && !e.data.missed && unseen.has(tradeKey(e))).map((e) => [e.id, e]))
    const rows = new Map(j.rows.filter((row) => index.has(row.id)).map((row) => [row.id, row]))
    for (const entry of index.values()) {
      const key = tradeKey(entry)
      sight.trades[key] = tradeSeen(tradeSide(entry, rows.get(entry.id), linkedTo(entry.id, moments, now)).page, notes.trades[key]!, entry.updatedAt, now)
    }
  }
  const days = dayRecordsOf(entries, input.days)
  for (const [key, note] of Object.entries(notes.days)) {
    if (note.seen || note.sleep === undefined || !key.startsWith(CT + '|')) continue
    const record = days.get(key.slice(-10))
    const page = dayFacts(record, config).sleep
    sight.days[key] = {
      at: now,
      ...(page === undefined ? {} : { sleep: page }),
      ...(page === undefined || page === note.sleep ? {} : { counts: sleepCounts(page, record, { ...note, seen: undefined }) })
    }
  }
  return sight
}

function validSize(row: Observation, entry: Entry) {
  const d = entry.data
  if (!row.symbol) return
  const taken = d.legs.filter((x) => x.status === 'taken')
  if (taken.some((x) => x.unnamed && x.unnamed.count !== 1)) return
  if (row.size && row.size > 0) return row.size
  if (!taken.length && d.contracts && d.contracts > 0 && d.origins.contracts?.from !== 'default') return d.contracts
  return
}

function sample(input: Inputs, horizon: Horizon) {
  const { entries, config, journal: j, notes, moments, now } = input
  const sets = [input.data, ...(input.kept ?? [])]
  const index = new Map(entries.filter((e) => isLive(e) && e.data.kind === 'trade').map((e) => [e.id, e]))
  const days = dayRecordsOf(entries, input.days)
  const linked = new Map<string, MomentHint[]>()
  const passes: Decision[] = []
  // Passes left out because nothing shows they were said at the moment (see below), kept so the
  // count follows the same period, market and setup filters as everything else.
  const unproven: Pick<Decision, 'day' | 'symbol' | 'entry'>[] = []
  const stateNames = new Map(config.states.map((s) => [s.id, s.name]))
  const inTime = (m: MomentHint) => Number.isFinite(m.at) && m.at <= now
  /** `from` is where the move after the pass is measured from, when that is later than `at`. */
  const addPass = (
    id: string,
    day: string,
    at: number | null,
    text: string,
    symbol?: string,
    direction?: Side,
    entry?: Entry,
    from: number | null = at
  ) => {
    if (day > j.today || (at !== null && (!Number.isFinite(at) || at > now))) return
    const path = direction ? pathThrough(sets, symbol, from, direction, horizon, now) : undefined
    passes.push({
      id,
      title: [symbol, direction, 'passed'].filter(Boolean).join(' '),
      day,
      at,
      symbol,
      direction,
      text,
      entry,
      path,
      read: path && direction ? { side: direction, source: 'Pass', anchor: from, path } : undefined,
      mood: [],
      nervous: false,
      revenge: false,
      earlyExit: false,
      stopped: false,
      exitAtStop: false,
      flags: ['Pass']
    })
  }
  for (const m of moments) {
    if (!inTime(m)) continue
    // A pass written after its moment is not a pass made live. One from 0.8.1, with no written time,
    // was saved as he said it, so it counts (research/decisions.ts writtenTime).
    // Linked to a missed setup, that setup is judged by its own written time below.
    if (m.kind === 'pass' && receiptOf(m) !== 'live') {
      if (!m.entryId) unproven.push({ day: tradingDayAt(m.at, CT), symbol: m.symbol })
      continue
    }
    if (m.entryId) {
      const items = linked.get(m.entryId) ?? []
      items.push(m)
      linked.set(m.entryId, items)
    } else if (m.kind === 'pass') addPass('pass-' + m.id, tradingDayAt(m.at, CT), m.at, m.text, m.symbol, m.direction)
  }
  for (const entry of index.values()) {
    const d = entry.data
    if (!d.missed) continue
    const stamp = entryClock(entry, config.profile.timeZone)
    // A missed setup is a pass made at the time only with proof: a live pass he told Q, linked to it,
    // or its own written time (when it was logged), within the clock minute it names, as a bookmark's
    // receipt reads (research/decisions.ts). "passed on the MES long at 9:35", said at 9:35:40, was
    // said at the time; said at 4:12 PM after the move, it is hindsight; with no time named only what
    // he told Q shows when the pass was. Only the first counts.
    const written = Number.isFinite(d.loggedAt) ? d.loggedAt : entry.createdAt
    const span = d.imported ? 0 : MINUTE_MS
    const saidThen = (when: number): boolean => stamp.at !== null && receiptOf({ at: stamp.at, writtenAt: when }, span) === 'live'
    const p = linked
      .get(entry.id)
      ?.filter((m) => m.kind === 'pass' && tradingDayAt(m.at, CT) === stamp.day && (stamp.at === null || saidThen(m.at)))
      .sort((a, b) => a.at - b.at)[0]
    if (!p && !saidThen(written)) {
      const symbol = d.origins.instrument?.from !== 'default' && d.instrument ? d.instrument : undefined
      if (stamp.day <= j.today) unproven.push({ day: stamp.day, symbol, entry })
      continue
    }
    const symbol = d.origins.instrument?.from !== 'default' && d.instrument ? d.instrument : p?.symbol
    const direction = d.origins.direction?.from !== 'default' && d.direction ? d.direction : p?.direction
    // The move after the pass starts at the first full bar after he said it, to Q or in the entry's own
    // words: what he could already see inside the minute it names is never counted as following it.
    const at = stamp.at ?? p?.at ?? null
    addPass(entry.id, stamp.day, at, d.rawText || p?.text || '', symbol, direction, entry, at === null ? at : Math.max(at, p?.at ?? written))
  }
  const taken: Decision[] = []
  for (const row of j.rows) {
    const entry = index.get(row.id)
    if (!entry || entry.data.missed) continue
    const d = entry.data
    // The trade's page and its day's page in Trades, and a check-in he saved in Q before it stopped
    // asking (never asked again, never deleted: Editor.tsx). What only one says counts; where both
    // say something different, his later word does (`settle`).
    const checkin = notes.trades[tradeKey(entry)]
    const earlierDay = notes.days[dayKey(CT, row.day)]
    const record = days.get(d.day)
    const day = dayFacts(record, config)
    const direction = d.origins.direction?.from === 'default' ? undefined : (d.direction ?? undefined)
    const path = direction ? pathThrough(sets, row.symbol, row.start, direction, horizon, now) : undefined
    // What its page says, with what he told Q at the moment (its linked idea, exit and entry): the
    // side the trade's page compares an earlier check-in with too (`tradeSide`).
    const side = tradeSide(entry, row, linked.get(row.id) ?? [])
    // Only a directly linked idea stated before the execution can evidence an ex-ante view.
    // A manually entered bias can have been written later. Keep those cohorts separate.
    const { idea, exitText, exit: explicit } = side.said
    const bias =
      idea?.direction ??
      (d.origins.bias?.from !== 'default' && d.bias === 'bullish'
        ? 'long'
        : d.origins.bias?.from !== 'default' && d.bias === 'bearish'
          ? 'short'
          : undefined)
    const anchor = idea?.at ?? row.start
    const read: Read | undefined = bias
      ? {
          source: idea ? 'Linked idea' : 'Journal bias',
          side: bias,
          anchor,
          path: pathThrough(sets, row.symbol, anchor, bias, horizon, now)
        }
      : undefined
    const states = d.states.filter((s) => s.origin?.from !== 'default' && s.phase !== 'after')
    const exitMood = /\b(?:i (?:was |got |felt |am )?|i['’]m |feeling )(?:nervous|anxious|scared|fearful)\b/i.test(explicit)
    // How he felt: the trade's own states, an exit he said nervously, and a check-in he saved before;
    // how he went into the day: the feelings of the day's plan before the open, and a day check-in.
    // Feelings go together (groups can overlap), so none of them is ever dropped.
    const felt = [exitMood ? 'Anxious' : '', ...states.map((s) => stateNames.get(s.id))].filter((v): v is string => !!v)
    const mood = [...new Set([...felt, checkin?.feeling, ...day.feelings, earlierDay?.feeling].filter((v): v is string => !!v))]
    const nervous =
      states.some((s) => s.id === 'anxious' || s.id === 'fearful') ||
      exitMood ||
      checkin?.feeling === 'Anxious' ||
      checkin?.feeling === 'Fearful'
    // The exit: Cut winner early (his tag or his words at the exit), stopped out, or to plan in his
    // words; the entry: his Entered early or Entered late tag; confidence: a rating he said.
    const { revenge, noRevenge, exit, timing, confidence, confidenceFrom } = settle(side.page, checkin, entry.updatedAt, side.told)
    const earlyExit = exit === 'cut early'
    const stopped = exit === 'stopped'
    const exitAtStop =
      !exit &&
      d.stopPrice !== null &&
      d.stopPrice === d.exitPrice &&
      d.origins.stopPrice?.from !== 'default' &&
      d.origins.exitPrice?.from !== 'default'
    const flags = [
      earlyExit ? 'Cut early' : '',
      revenge ? 'Revenge' : noRevenge ? 'No revenge' : '',
      stopped ? 'Stopped' : exitAtStop ? 'Exit at stop' : exit && !earlyExit ? 'Exit ' + exit : '',
      timing ? 'Entry ' + timing : '',
      confidence ? 'Confidence ' + confidence + '/5' : ''
    ].filter(Boolean)
    const after = direction ? pathThrough(sets, row.symbol, row.end, direction, horizon, now) : undefined
    taken.push({
      id: row.id,
      day: row.day,
      title: row.title,
      at: row.start,
      symbol: row.symbol,
      direction,
      text: [d.rawText, exitText && !d.rawText.includes(exitText) ? exitText : undefined].filter(Boolean).join('\n'),
      entry,
      row,
      read,
      path,
      mood,
      nervous,
      revenge,
      earlyExit,
      stopped,
      exitAtStop,
      timing,
      exit,
      confidence,
      confidenceFrom,
      sleep: laterSleep(day.sleep, record, earlierDay),
      flags,
      size: validSize(row, entry),
      after: after && typeof after === 'object' ? after : undefined
    })
  }
  return { taken: taken.sort(byNewest), passes: passes.sort(byNewest), unproven }
}

export function results(items: Decision[], basis: Basis) {
  const t = totals(
    items.flatMap((d) => (d.row ? [d.row] : [])),
    basis
  )
  return {
    ...t,
    days: new Set(items.map((d) => d.day)).size,
    // Out of those won or lost, as Stats counts them; the breakevens beside.
    winRate: t.known && !t.decided ? evenWords(t.flats) : rateText(t.wins, t.decided) + (t.flats ? ' · ' + t.flats + ' BE' : ''),
    meanLabel: valueText(t.mean, basis),
    sumLabel: valueText(t.total, basis)
  }
}
export function directionStats(items: Decision[], kind: 'path' | 'read' = 'path') {
  const paths = kind === 'path' ? items.filter(hasPath).map((d) => d.path) : items.filter(hasRead).map((d) => d.read.path)
  const aligned = paths.filter((p) => p.aligned === true).length,
    flat = paths.filter((p) => p.aligned === null).length
  return { count: paths.length, aligned, flat, opposite: paths.length - aligned - flat, pct: rateText(aligned, paths.length) }
}
export type Group = { label: string; items: Decision[] }
export const group = (label: string, items: Decision[]): Group => ({ label, items })
/** The trading days a group's items come from. */
export const daysOf = (g: Group) => new Set(g.items.map((d) => d.day)).size
/**
 * A comparison reads as limited unless two groups or more have trades and every group shown has the
 * shared minimum of trades over enough trading days (q/sample.ts `enoughGroup`). One rule for the
 * Behavior panels and Q's chat answer, so the two never disagree.
 */
export function limitedComparison(groups: readonly Group[], shown: readonly Group[] = groups) {
  const used = groups.filter((g) => g.items.length > 0)
  return used.length < 2 || shown.some((g) => g.items.length > 0 && !enoughGroup(g.items.length, daysOf(g)))
}
function groupBy(items: Decision[], by: (d: Decision) => string[]) {
  const result = new Map<string, Decision[]>()
  for (const d of items) {
    for (const key of by(d)) {
      const bucket = result.get(key) ?? []
      bucket.push(d)
      result.set(key, bucket)
    }
  }
  return Array.from(result, ([label, rows]) => group(label, rows)).sort(
    (a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label)
  )
}
export const avgFollowing = (g: Group) =>
  g.items.length ? (g.items.reduce((sum, d) => sum + (d.following ?? 0), 0) / g.items.length).toFixed(2) : '—'
export const perDay = (group: Group) => {
  const n = new Set(group.items.map((d) => d.day)).size
  return n ? (group.items.length / n).toFixed(1) : '—'
}

// Resolve the previous trade and previous session on the full journal first. A filter must
// never silently turn the two MES trades either side of an intervening NQ loss into neighbors.
function sequences(all: Decision[], input: Inputs, basis: Basis) {
  const j = input.journal
  const buckets = new Map<string, Decision[]>()
  for (const d of all) {
    const prev = buckets.get(d.day) ?? []
    prev.push(d)
    buckets.set(d.day, prev)
  }
  const days = Array.from(new Set([...buckets.keys(), ...j.runs])).sort()
  const afterLosses = new Set<string>(),
    afterLoss = new Set<string>(),
    quick = new Set<string>(),
    sizedUp = new Set<string>(),
    knownSize = new Set<string>(),
    afterGreen = new Set<string>(),
    afterPayout = new Set<string>(),
    dayBench = new Set<string>(),
    ordered = new Set<string>(),
    afterWin = new Set<string>()
  let greenStreak = 0,
    priorGood = false
  // A payout: said on that day's page in Trades ("payout came in"), or marked in a day check-in he saved before.
  const payoutDays = [
    ...new Set([
      ...[...dayRecordsOf(input.entries, input.days)].filter(([, record]) => dayFacts(record, input.config).payout).map(([day]) => day),
      ...Object.entries(input.notes.days)
        .filter(([k, n]) => k.startsWith(CT + '|') && n.payout)
        .map(([k]) => k.slice(-10))
    ])
  ].sort()
  let payoutIndex = 0
  for (const day of days) {
    const items = buckets.get(day)?.slice().reverse() ?? []
    let payout = false
    while (payoutIndex < payoutDays.length && payoutDays[payoutIndex]! < day) {
      payout = true
      payoutIndex++
    }
    if (!items.length || j.runs.has(day) || day >= j.today) {
      greenStreak = 0
      priorGood = false
      continue
    }
    if (payout) afterPayout.add(day)
    if (priorGood) {
      dayBench.add(day)
      if (greenStreak >= 2) afterGreen.add(day)
    }
    const result = results(items, basis)
    priorGood = result.measured === items.length && result.total !== null
    greenStreak = priorGood && result.total! > 0 ? greenStreak + 1 : 0
    if (
      items.some(
        (d, i) =>
          d.at === null ||
          d.row!.end === null ||
          d.at > d.row!.end ||
          d.row!.outcome === null ||
          (i > 0 && d.at! <= items[i - 1]!.row!.end!)
      )
    )
      continue
    ordered.add(day)
    let losses = 0,
      next = 0
    for (const [i, d] of items.entries()) {
      const until = d.row!.end! + 30 * minute
      if (tradingDayAt(until, CT) === day) {
        next = Math.max(next, i + 1)
        while (next < items.length && items[next]!.at! <= until) next++
        d.following = next - i - 1
      }
      const last = items[i - 1]
      if (last && last.row!.outcome === 'loss') {
        afterLoss.add(d.id)
        if (losses >= 2) afterLosses.add(d.id)
        if (d.at! - last.row!.end! <= 5 * minute) quick.add(d.id)
        if (last.symbol && d.symbol === last.symbol && d.size && last.size) {
          knownSize.add(d.id)
          if (d.size > last.size) sizedUp.add(d.id)
        }
      }
      if (last && last.row!.outcome === 'win') afterWin.add(d.id)
      losses = d.row!.outcome === 'loss' ? losses + 1 : 0
    }
  }
  return { afterLosses, afterLoss, quick, sizedUp, knownSize, afterGreen, afterPayout, dayBench, ordered, afterWin, payoutDays }
}
export function report(input: Inputs, scope: Scope = {}) {
  const j = input.journal,
    period = scope.period ?? 'all',
    horizon = scope.horizon ?? 30
  const { taken: all, passes: skips, unproven: unprovenPasses } = sample(input, horizon)
  const bounds = sourceDays(j.today, period)
  const keep = (d: Pick<Decision, 'day' | 'symbol' | 'entry'>) =>
    (!bounds || (d.day >= bounds.from && d.day <= bounds.to)) &&
    (!scope.symbol || d.symbol === scope.symbol) &&
    (!scope.setup || d.entry?.data.setup === scope.setup)
  const taken = all.filter(keep),
    passes = skips.filter(keep),
    unproven = unprovenPasses.filter(keep).length
  const basis =
    j.unit === 'r'
      ? 'r'
      : (scope.basis ??
        chooseBasis(
          j,
          taken.map((d) => d.row!)
        ))
  const seq = sequences(all, input, basis)
  const paths = taken.filter(hasPath),
    reads = taken.filter(hasRead)
  const matches = reads.filter((d) => d.read.path.aligned === true && d.at !== null && d.at < d.read.path.until)
  const agreed = matches.filter((d) => d.direction === d.read.side)
  const correctLost = agreed.filter((d) => d.row?.outcome === 'loss')
  const reversed = matches.filter((d) => d.direction && d.direction !== d.read.side)
  const alignedLoss = paths.filter((d) => d.row?.outcome === 'loss' && d.path.aligned === true)
  // Explicit stop labels and exact price matches are different evidence.
  const stopped = alignedLoss.filter((d) => d.stopped && d.row?.end !== null && d.row!.end! < d.path.until)
  const atStop = alignedLoss.filter((d) => d.exitAtStop && d.row?.end !== null && d.row!.end! < d.path.until)
  const missed = passes.filter(hasPath)
  const misses = new Map<Coverage | string, number>()
  for (const d of [...taken, ...passes])
    if (!hasPath(d)) {
      const reason = typeof d.path === 'string' ? d.path : 'side'
      misses.set(reason, (misses.get(reason) ?? 0) + 1)
    }
  const early = taken.filter((d) => d.earlyExit),
    nervous = early.filter((d) => d.nervous)
  const afterLoss = taken.filter((d) => seq.afterLoss.has(d.id))
  const afterLosses = taken.filter((d) => seq.afterLosses.has(d.id))
  const fast = afterLoss.filter((d) => seq.quick.has(d.id))
  const ready = taken.filter((d) => d.row![basis] !== null)
  const trends = groupBy(ready, (d) => [d.day]).sort((a, b) => a.label.localeCompare(b.label))
  const half = Math.floor(trends.length / 2)
  const profits = ready.slice().sort((a, b) => b.row![basis]! - a.row![basis]!)
  const top = profits.slice(0, Math.ceil(ready.length * 0.1))
  const positives = profits.filter((d) => d.row![basis]! > 0)
  const gains = results(positives, basis).total,
    topGains = results(
      top.filter((d) => d.row![basis]! > 0),
      basis
    ).total
  const ratios = ready.flatMap((d) => (d.size && d.row?.accounts === 1 && d.symbol && basis !== 'r' ? [d] : []))
  const bySymbol = groupBy(ratios, (d) => [d.symbol!]).sort((a, b) => b.items.length - a.items.length)
  const lead = bySymbol[0]
  const averageSize = (s: Decision[]) => s.reduce((acc, d) => acc + d.size!, 0) / s.length
  const sizeTrend =
    lead && lead.items.length >= 2
      ? (() => {
          const split = Math.floor(lead.items.length / 2)
          return {
            symbol: lead.label,
            groups: [group('Earlier', lead.items.slice(-split)), group('Recent', lead.items.slice(0, split))].map((g) => {
              const pnl = results(g.items, basis)
              const size = averageSize(g.items)
              return { ...g, size, perContract: pnl.mean === null ? null : pnl.mean / size }
            })
          }
        })()
      : undefined
  const winDays = taken.filter((d) => seq.dayBench.has(d.day))
  const payoutDays = taken.filter((d) => d.day < j.today && !j.runs.has(d.day))
  const complete = taken.filter((d) => seq.ordered.has(d.day))
  const timing = [
    group(
      'Early',
      taken.filter((d) => d.timing === 'early')
    ),
    group(
      'On plan',
      taken.filter((d) => d.timing === 'on plan')
    ),
    group(
      'Late',
      taken.filter((d) => d.timing === 'late')
    )
  ]
  const groups = {
    bias: [
      group(
        'Linked ideas',
        reads.filter((d) => d.read.source === 'Linked idea')
      ),
      group(
        'Journal bias',
        reads.filter((d) => d.read.source === 'Journal bias')
      )
    ],
    calls: [
      group('Aligned and lost', correctLost),
      group('Traded against the read', reversed),
      group(
        'Aligned and won',
        agreed.filter((d) => d.row?.outcome === 'win')
      )
    ],
    stopped: [group('Marked stopped', stopped), group('Exit matched stop', atStop)],
    taken: [group('Taken', paths), group('Passed', missed)],
    confidence: [
      group(
        'High · 4–5',
        taken.filter((d) => d.confidence !== undefined && d.confidence >= 4)
      ),
      group(
        'Medium · 3 to <4',
        taken.filter((d) => d.confidence !== undefined && d.confidence >= 3 && d.confidence < 4)
      ),
      group(
        'Low · under 3',
        taken.filter((d) => d.confidence !== undefined && d.confidence < 3)
      )
    ],
    sleep: [
      group(
        'Under 7 hours',
        taken.filter((d) => d.sleep !== undefined && d.sleep < 7)
      ),
      group(
        '7+ hours',
        taken.filter((d) => d.sleep !== undefined && d.sleep >= 7)
      )
    ],
    mood: groupBy(taken, (d) => d.mood),
    exits: [
      group('Cut early', early),
      group('Anxious + cut early', nervous),
      group(
        'Exit on plan',
        taken.filter((d) => d.exit === 'on plan')
      )
    ],
    afterExit: [
      group(
        'Higher for longs or lower for shorts',
        early.filter((d) => d.after?.aligned === true)
      ),
      group(
        'Moved against the trade',
        early.filter((d) => d.after?.aligned === false)
      ),
      group(
        'Flat',
        early.filter((d) => d.after?.aligned === null)
      )
    ],
    revenge: [
      group(
        'Tagged revenge',
        taken.filter((d) => d.revenge)
      ),
      group(
        'Other trades',
        taken.filter((d) => !d.revenge)
      )
    ],
    frequency: [
      group(
        'After a loss',
        complete.filter((d) => d.row?.outcome === 'loss' && d.following !== undefined)
      ),
      group(
        'After a win',
        complete.filter((d) => d.row?.outcome === 'win' && d.following !== undefined)
      )
    ],
    reentry: [
      group('Within 5 min', fast),
      group(
        'Over 5 min',
        afterLoss.filter((d) => !seq.quick.has(d.id))
      )
    ],
    upsize: [
      group(
        'Added size',
        afterLoss.filter((d) => seq.sizedUp.has(d.id))
      ),
      group(
        'Same or smaller',
        afterLoss.filter((d) => seq.knownSize.has(d.id) && !seq.sizedUp.has(d.id))
      )
    ],
    streak: [
      group(
        'After one loss',
        afterLoss.filter((d) => !seq.afterLosses.has(d.id))
      ),
      group('After 2+ losses', afterLosses),
      group(
        'After a win',
        complete.filter((d) => seq.afterWin.has(d.id))
      )
    ],
    cutAfterLoss: [
      group(
        'After 2+ losses',
        afterLosses.filter((d) => d.row?.outcome === 'win')
      ),
      group(
        'Other winners',
        complete.filter((d) => d.row?.outcome === 'win' && !seq.afterLosses.has(d.id))
      )
    ],
    afterWins: [
      group(
        'After 2+ green days',
        winDays.filter((d) => seq.afterGreen.has(d.day))
      ),
      group(
        'Other days',
        winDays.filter((d) => !seq.afterGreen.has(d.day))
      )
    ],
    payout: [
      group(
        'Next session',
        payoutDays.filter((d) => seq.afterPayout.has(d.day))
      ),
      group(
        'Other sessions',
        payoutDays.filter((d) => !seq.afterPayout.has(d.day))
      )
    ],
    trend: [
      group(
        'Earlier',
        half
          ? trends
              .slice(0, half)
              .flatMap((g) => g.items)
              .sort(byNewest)
          : []
      ),
      group(
        'Recent',
        half
          ? trends
              .slice(-half)
              .flatMap((g) => g.items)
              .sort(byNewest)
          : []
      )
    ],
    profit: [group('Top 10%', top), group('Rest', profits.slice(top.length))],
    timing
  }
  return {
    period,
    horizon,
    basis,
    taken,
    passes,
    /** Passes not counted: written after their moment, or with nothing to show when they were said. */
    unproven,
    ready,
    paths,
    reads,
    alignedLoss,
    agreed,
    correctLost,
    stopped,
    nervous,
    groups,
    afterLosses,
    fast,
    seq,
    sizeTrend,
    trends,
    misses,
    // A share of the gains only from the shared minimum of measured trades; the amounts always.
    concentration: topGains && gains && enough(ready.length) ? Math.round((100 * topGains) / gains) + '%' : undefined,
    profit: { top: top.length, topGains, gains, measured: ready.length },
    summary: results(taken, basis),
    source: basisText(basis),
    methods: {
      candles:
        'From the first complete bar at or after the event through the close ' +
        horizon +
        ' min later. Flat counts in the denominator. Exact symbol and continuous bars only.',
      sequence:
        'Past trading days only. Sequence checks skip grouped, incomplete, tied or overlapping trades. Prior context uses all symbols and accounts before filters.',
      trend:
        'Equal numbers of earlier and recent active days. The middle day drops out when the count is odd. Size, copies and market conditions can change.'
    }
  }
}
export type Report = ReturnType<typeof report>
/** "The top 3 of 30 trades made +$1,200 of the +$3,000 in positive results (40%)." */
export function profitLine(r: Report) {
  const { top, topGains, gains, measured } = r.profit
  if (!measured || !gains || topGains === null) return ''
  return (
    `The top ${top} of ${measured} trades made ${valueText(topGains, r.basis)} of the ${valueText(gains, r.basis)} in positive results` +
    ` (${r.concentration ?? 'share: ' + notYet(measured)}).`
  )
}
export type Topic = keyof Report['groups']
