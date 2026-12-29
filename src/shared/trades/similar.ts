/**
 * "Looks like" (spec 4.2): which earlier entry a new one resembles, and one calm line saying so.
 * The line names what the two share and how the earlier one went. It never says how this one
 * will go: a resemblance is something to look at, not a forecast.
 *
 * Nothing here is learned or tuned: two entries are compared by the facts on them, each with a
 * fixed weight, and an earlier entry is a look-alike only past three fixed thresholds.
 */
import { entryNet, inNoFigure, isSaidOnly, isTradeLike, markOf, planOf, realizedR } from './math'
import { JOINED_MINUS, MINUS } from './minus'
import { compareWhen, dayLabel, isLive, labelOf, sessionKey } from './query'
import type { Cents, Entry, EntryData, JournalConfig, R100, Timeframe } from './types'

export type FeatureKind = 'setup' | 'confluence' | 'session' | 'mistake' | 'market' | 'direction' | 'timeframe' | 'state'

export interface Feature {
  kind: FeatureKind
  /** A list id, a window id, 'sp' / 'nq', 'long' / 'short', or a timeframe. */
  id: string
  weight: number
  /** A confluence only: the timeframes it was said with ("5m FVG"). */
  tfs: Timeframe[]
}

const WEIGHTS: Record<FeatureKind, number> = { setup: 3, confluence: 2, session: 2, mistake: 2, market: 1, direction: 1, timeframe: 1, state: 1 }
/** A confluence both entries have on the same timeframe. */
const SAME_TIMEFRAME_WEIGHT = 3

/** The share of everything either entry has that both have: 0.60, kept as a whole percentage so the test is exact. */
const SCORE_PERCENT = 60
export const LOOK_ALIKE_SCORE = SCORE_PERCENT / 100
export const LOOK_ALIKE_SHARED_WEIGHT = 6
/** Without the same setup, at least this many confluences must be shared. */
export const LOOK_ALIKE_CONFLUENCES = 2

type Windows = Pick<JournalConfig, 'windows'>

/** What an entry is compared by. Each thing counts once: a state felt before and after is one state. */
export function featuresOf(entry: Entry | EntryData, config: Windows): Feature[] {
  const data = 'data' in entry ? entry.data : entry
  const features = new Map<string, Feature>()
  const add = (kind: FeatureKind, id: string | null, tf: Timeframe | null = null): void => {
    if (id === null) return
    const key = `${kind}:${id}`
    let feature = features.get(key)
    if (!feature) features.set(key, (feature = { kind, id, weight: WEIGHTS[kind], tfs: [] }))
    if (tf !== null && !feature.tfs.includes(tf)) feature.tfs.push(tf)
  }
  add('setup', data.setup)
  for (const item of data.confluences) add('confluence', item.id, item.tf)
  add('session', sessionKey(data, config))
  for (const item of data.mistakes) add('mistake', item.id)
  add('market', data.instrument === 'ES' || data.instrument === 'MES' ? 'sp' : data.instrument === 'NQ' || data.instrument === 'MNQ' ? 'nq' : null)
  add('direction', data.direction)
  for (const item of data.timeframes) add('timeframe', item.id)
  for (const item of data.states) add('state', item.id)
  return [...features.values()]
}

export interface SharedFeature {
  kind: FeatureKind
  id: string
  /** 3 for a confluence on the same timeframe in both. */
  weight: number
  /** That timeframe. */
  tf: Timeframe | null
}

export interface Similarity {
  /** Shared weight ÷ the weight of everything either entry has, 0 to 1. */
  score: number
  sharedWeight: number
  /** Everything either entry has. */
  totalWeight: number
  /** In the order of the first entry's facts. */
  shared: SharedFeature[]
}

export function similarity(a: Entry | EntryData, b: Entry | EntryData, config: Windows): Similarity {
  const left = featuresOf(a, config)
  const right = new Map(featuresOf(b, config).map((feature) => [`${feature.kind}:${feature.id}`, feature]))
  const shared: SharedFeature[] = []
  let sharedWeight = 0
  let totalWeight = 0
  for (const feature of left) {
    const key = `${feature.kind}:${feature.id}`
    const other = right.get(key)
    if (!other) {
      totalWeight += feature.weight
      continue
    }
    right.delete(key)
    const tf = feature.tfs.find((item) => other.tfs.includes(item)) ?? null
    const weight = tf !== null ? SAME_TIMEFRAME_WEIGHT : feature.weight
    shared.push({ kind: feature.kind, id: feature.id, weight, tf })
    sharedWeight += weight
    totalWeight += weight
  }
  for (const feature of right.values()) totalWeight += feature.weight
  return { score: totalWeight === 0 ? 0 : sharedWeight / totalWeight, sharedWeight, totalWeight, shared }
}

/** Whether a comparison is past all three thresholds. */
export function isLookAlike(result: Similarity): boolean {
  // Whole numbers, so a score of exactly 0.60 never falls on the wrong side of a rounding.
  if (result.sharedWeight * 100 < SCORE_PERCENT * result.totalWeight || result.sharedWeight < LOOK_ALIKE_SHARED_WEIGHT) return false
  return result.shared.some((item) => item.kind === 'setup') || result.shared.filter((item) => item.kind === 'confluence').length >= LOOK_ALIKE_CONFLUENCES
}

export interface LookAlike extends Similarity {
  entry: Entry
}

/**
 * The earlier entries this one looks like: from an earlier trading day, live, and past the
 * thresholds. The best score first; on a tie the more recent.
 */
export function findLookAlikes(entry: Entry, entries: readonly Entry[], config: Pick<JournalConfig, 'windows' | 'profile'>): LookAlike[] {
  const zone = config.profile.timeZone
  const found: LookAlike[] = []
  // A day's own record looks like nothing, and nothing looks like it (`isLive` leaves it out below).
  if (!isTradeLike(entry)) return found
  for (const other of entries) {
    if (other.id === entry.id || !isLive(other) || other.data.day >= entry.data.day) continue
    const result = similarity(entry, other, config)
    if (isLookAlike(result)) found.push({ ...result, entry: other })
  }
  return found.sort((a, b) => b.score - a.score || compareWhen(b.entry, a.entry, zone))
}

// ---------------------------------------------------------------- the line


const digits = (value: number, places: number): string => {
  const text = (Math.abs(value) / 100).toFixed(places)
  const [whole, fraction] = text.split('.')
  return `${whole!.replace(/\B(?=(\d{3})+$)/g, ',')}${fraction ? `.${fraction}` : ''}`
}

/**
 * "+$480", "−$1,250.50": always a sign, the true minus, cents only when there are some. The minus
 * is joined to the dollars (minus.ts), so no line ends between them.
 */
export function moneyText(cents: Cents): string {
  const sign = cents > 0 ? '+' : cents < 0 ? JOINED_MINUS : ''
  return `${sign}$${digits(cents, cents % 100 === 0 ? 0 : 2)}`
}

/** "+2.3R", "−1R", "0R": one decimal at most, everywhere, so two of them side by side read the same way. */
export function rText(r: R100): string {
  const tenths = Math.round(Math.abs(r) / 10)
  return `${tenths === 0 ? '' : r > 0 ? '+' : MINUS}${digits(tenths * 10, tenths % 10 === 0 ? 0 : 1)}R`
}

/** The id of the liquidity sweep in the starting list: it is said as what came first ("… after a sweep"). */
const SWEEP_ID = 'sweep'

/**
 * What the two share, in words: the session, the setup, then the confluences (with the timeframe
 * both had them on), the sweep last as "after a sweep". The lighter things (market, direction,
 * timeframes, mistakes, states) are only named when nothing heavier is shared.
 */
function sharedText(shared: readonly SharedFeature[], config: JournalConfig): string {
  const ctx = { config, today: '' }
  const of = (kind: FeatureKind): SharedFeature[] => shared.filter((item) => item.kind === kind)
  const parts = [...of('session').map((item) => labelOf('session', item.id, ctx)), ...of('setup').map((item) => labelOf('setup', item.id, ctx))]
  let sweep = false
  for (const item of of('confluence')) {
    if (item.id === SWEEP_ID) sweep = true
    else parts.push(`${item.tf ? `${item.tf} ` : ''}${labelOf('confluence', item.id, ctx)}`)
  }
  if (sweep) return parts.length > 0 ? `${parts.join(', ')} after a sweep` : 'a sweep first'
  if (parts.length > 0) return parts.join(', ')
  return [
    ...of('mistake').map((item) => labelOf('mistake', item.id, ctx)),
    ...of('market').map((item) => labelOf('market', item.id, ctx)),
    ...of('direction').map((item) => item.id),
    ...of('timeframe').map((item) => item.id),
    ...of('state').map((item) => labelOf('state', item.id, ctx))
  ].join(', ')
}

/** How the earlier one went, in the lens's unit: a number when there is one, else the outcome in a word. */
function resultText(data: EntryData, config: JournalConfig, unit: 'money' | 'r'): string {
  const r = realizedR(data, { config })
  if (unit === 'money') {
    const net = entryNet(data, { config })
    // Said as the rest of the tab says it: worked out without fees, or not every account in yet.
    if (net.known) return `${moneyText(net.cents)}${net.beforeFees ? ' before fees' : ''}${net.partial ? ' so far' : ''}`
  }
  if (r !== null) return rText(r)
  // In R mode a dollar figure is never shown, so money only tells which way it went.
  const mark = markOf(data, { config })
  return mark === 'up' ? 'a win' : mark === 'down' ? 'a loss' : mark === 'flat' ? 'breakeven' : 'no result logged'
}

/**
 * "Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$480,
 * plan followed 5 of 6." Without a name it starts "This looks like". The plan is only said when
 * he tracks his rules and a rule was answered. Something he did not take has no result of his, so the line stops at what is shared.
 */
export function lookAlikeLine(entry: Entry, match: LookAlike, config: JournalConfig, unit: 'money' | 'r'): string {
  const data = match.entry.data
  const name = config.profile.name.trim()
  const date = dayLabel(data.day, entry.data.day)
  // Said only (math.ts `isSaidOnly`): told to Q, or typed in the journal, with no file behind it yet.
  const what = data.missed ? `one you didn’t take on ${date}` : isSaidOnly(data) ? `one you ${data.said ? 'told Q about' : 'typed'} on ${date} (said only)` : `your ${data.kind === 'run' ? 'run' : 'trade'} from ${date}`
  const shared = sharedText(match.shared, config)
  const opening = `${name ? `${name}, this` : 'This'} looks like ${what}${shared ? `: ${shared}` : ''}.`
  // No result of his: a setup he did not take, and a trade only said (typed, or told to Q) until a file confirms it.
  if (inNoFigure(data)) return opening
  // The plan only when he tracks his rules (Profile.trackRules): otherwise it is shown nowhere.
  const plan = config.profile.trackRules === true ? planOf(data) : { answered: 0, followed: 0 }
  return `${opening} That one: ${resultText(data, config, unit)}${plan.answered > 0 ? `, plan followed ${plan.followed} of ${plan.answered}` : ''}.`
}
